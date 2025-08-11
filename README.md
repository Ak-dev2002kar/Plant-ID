
# Plant Library — Fullstack (MongoDB + Cloudinary)

This project packages the frontend (index.html) and a Node.js + Express backend that stores data in MongoDB and uploads images to Cloudinary.

## Files
- `index.html` — Frontend single-file app (talks to `/api/*` endpoints)
- `server.js` — Express backend with routes for categories, plants, and image upload
- `package.json` — Node dependencies
- `.env.example` — sample environment variables

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create a `.env` file in the project root (same directory as `server.js`) with:
```
MONGODB_URI=your_mongodb_connection_string
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
PORT=5000
```

3. Start the server:
```bash
npm run dev
# or
npm start
```

4. Open the frontend:
- Serve `index.html` from the `public` folder or open it directly in browser.
- The frontend expects the backend to be reachable at the same origin (`/api/...`). For development, run the server on `http://localhost:5000` and serve `index.html` from the server's `public` folder or place `index.html` into a `public` directory.

## Notes & Limitations
- Categories are stored as nested documents. Some operations (like renaming nested nodes) are implemented by searching and saving the parent document.
- Images are uploaded to Cloudinary; their secure URLs are stored in MongoDB. There's no client-side size limit — large files will be uploaded (Cloudinary account limits still apply).
- This is a starter template. You may want to harden validation, error handling, and authentication (e.g., add user accounts) for production.

