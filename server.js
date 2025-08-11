require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const streamifier = require('streamifier');
const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || '',
  api_key: process.env.CLOUDINARY_API_KEY || '',
  api_secret: process.env.CLOUDINARY_API_SECRET || ''
});

const upload = multer(); // memory storage

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// --- Mongo models ---
const CategorySchema = new mongoose.Schema({
  name: String,
  children: []
}, { strict: false });

// Make it recursive:
CategorySchema.add({
  children: [CategorySchema]
});

const PlantSchema = new mongoose.Schema({
  name: String,
  details: String,
  catPath: [String],
  images: [{ url: String, public_id: String }],
}, { timestamps: true });

const Category = mongoose.model('Category', CategorySchema);
const Plant = mongoose.model('Plant', PlantSchema);

// --- Connect MongoDB ---
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/plantlibrary';
mongoose.connect(MONGODB_URI)
  .then(() => console.log('Mongo connected'))
  .catch(err => console.error('Mongo connection error', err));

// --- Helper: upload buffer to Cloudinary ---
function uploadStreamToCloudinary(buffer, folder = 'plant-library') {
  return new Promise((resolve, reject) => {
    const writeStream = cloudinary.uploader.upload_stream({ folder }, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    streamifier.createReadStream(buffer).pipe(writeStream);
  });
}

// --- Routes: categories ---
// Get categories
app.get('/api/categories', async (req, res) => {
  try {
    let cats = await Category.find().lean();
    if (!cats || cats.length === 0) {
      cats = [
        { name: 'Succulents', children: [{ name: 'Aloe', children: [] }, { name: 'Echeveria', children: [] }] },
        { name: 'Herbs', children: [{ name: 'Mint', children: [{ name: 'Spearmint', children: [] }] }] }
      ];
      await Category.insertMany(cats);
      cats = await Category.find().lean();
    }
    res.json(cats);
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// Create category
app.post('/api/categories', async (req, res) => {
  try {
    const { name, parentId } = req.body;
    console.log("Incoming category request:", req.body);

    if (!name) return res.status(400).send('Name required');

    if (!parentId) {
      const c = new Category({ name, children: [] });
      await c.save();
      return res.json(c);
    }

    const all = await Category.find();
    let updatedDoc = null;

    const walk = (nodes) => {
      for (let n of nodes) {
        if (n._id && n._id.toString() === parentId) {
          n.children.push({ name, children: [] });
          updatedDoc = true;
          return;
        }
        if (n.children) walk(n.children);
      }
    };

    for (let doc of all) {
      // Check root node itself
      if (doc._id.toString() === parentId) {
        doc.children.push({ name, children: [] });
        await doc.save();
        return res.json({ ok: true });
      }
      walk(doc.children);
      if (updatedDoc) {
        await doc.save();
        return res.json({ ok: true });
      }
    }

    return res.status(404).send('Parent not found');
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// Rename category
app.put('/api/categories/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const { name } = req.body;
    const all = await Category.find();
    let found = false;
    const walk = (nodes) => {
      for (let n of nodes) {
        if (n._id && n._id.toString() === id) { n.name = name; found = true; return; }
        if (n.children) walk(n.children);
      }
    };
    for (let doc of all) {
      walk(doc.children);
      if (found) { await doc.save(); return res.json({ ok: true }); }
      if (doc._id.toString() === id) { doc.name = name; await doc.save(); return res.json({ ok: true }); }
    }
    res.status(404).send('Not found');
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// Delete category
app.delete('/api/categories/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const all = await Category.find();
    let deleted = false;

    const walkDelete = (nodes) => {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (n._id && n._id.toString() === id) {
          nodes.splice(i, 1);
          deleted = true;
        } else if (n.children) {
          walkDelete(n.children);
        }
      }
    };

    for (let doc of all) {
      if (doc._id.toString() === id) {
        await Category.deleteOne({ _id: doc._id });
        deleted = true;
        break;
      }
      walkDelete(doc.children);
      if (deleted) { await doc.save(); break; }
    }

    if (!deleted) return res.status(404).send('Not found');
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// --- Upload images endpoint ---
app.post('/api/upload', upload.array('images'), async (req, res) => {
  try {
    if (!req.files || !req.files.length) return res.status(400).send('No files');
    const outputs = [];
    for (const f of req.files) {
      const result = await uploadStreamToCloudinary(f.buffer);
      outputs.push({ url: result.secure_url, public_id: result.public_id });
    }
    res.json(outputs);
  } catch (err) {
    console.error(err);
    res.status(500).send('Upload failed: ' + err.message);
  }
});

// --- Plants endpoints ---
app.get('/api/plants', async (req, res) => {
  try {
    const plants = await Plant.find().lean();
    const out = plants.map(p => ({ ...p, images: (p.images || []).map(i => i.url) }));
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

app.post('/api/plants', upload.array('images'), async (req, res) => {
  try {
    const { name, details, catPath } = req.body;
    const cp = catPath ? JSON.parse(catPath) : [];
    const images = [];
    if (req.body.existingImages) {
      const existing = Array.isArray(req.body.existingImages) ? req.body.existingImages : [req.body.existingImages];
      for (const url of existing) images.push({ url, public_id: null });
    }
    if (req.files && req.files.length) {
      for (const f of req.files) {
        const r = await uploadStreamToCloudinary(f.buffer);
        images.push({ url: r.secure_url, public_id: r.public_id });
      }
    }
    const plant = new Plant({ name, details, catPath: cp, images });
    await plant.save();
    res.json(plant);
  } catch (err) {
    console.error(err);
    res.status(500).send('Failed to create plant: ' + err.message);
  }
});

app.put('/api/plants/:id', upload.array('images'), async (req, res) => {
  try {
    const id = req.params.id;
    const { name, details, catPath } = req.body;
    const cp = catPath ? JSON.parse(catPath) : [];
    const existing = req.body.existingImages
      ? (Array.isArray(req.body.existingImages) ? req.body.existingImages : [req.body.existingImages])
      : [];
    const images = existing.map(u => ({ url: u, public_id: null }));
    if (req.files && req.files.length) {
      for (const f of req.files) {
        const r = await uploadStreamToCloudinary(f.buffer);
        images.push({ url: r.secure_url, public_id: r.public_id });
      }
    }
    const plant = await Plant.findByIdAndUpdate(id, { name, details, catPath: cp, images }, { new: true, upsert: false });
    if (!plant) return res.status(404).send('Plant not found');
    res.json(plant);
  } catch (err) {
    console.error(err);
    res.status(500).send('Failed to update plant: ' + err.message);
  }
});

app.delete('/api/plants/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const plant = await Plant.findById(id);
    if (!plant) return res.status(404).send('Not found');
    for (const img of plant.images || []) {
      if (img.public_id) {
        try { await cloudinary.uploader.destroy(img.public_id); } catch (e) { console.warn('cloudinary destroy failed', e.message); }
      }
    }
    await Plant.deleteOne({ _id: plant._id });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).send('Failed to delete plant: ' + err.message);
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log('Server listening on', PORT));
