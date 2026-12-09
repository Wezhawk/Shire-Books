# Shire Books

A small, responsive book-review community built for static hosting on GitHub Pages, with Supabase handling accounts and data.

## Run locally

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. Copy `.env.example` to `.env` and add your project's URL and **publishable/anon key**:

   ```env
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
   ```

4. In Supabase **Authentication → URL Configuration**, set the Site URL to the deployed app URL, including `/Shire-Books/` for the default GitHub Pages project site. Add that URL and `http://localhost:5173/**` to the allowed Redirect URLs.
5. Install and start the app:

   ```sh
   npm install
   npm run dev
   ```

The browser key is public by design; row-level security in the SQL schema protects writes. Never put a Supabase `service_role` key in this app or in GitHub Pages.

## Deploy to GitHub Pages

1. Push this repository to GitHub using the `main` branch.
2. Add repository Actions secrets named `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with your Supabase project URL and public anon/publishable key.
3. In **Settings → Pages**, choose **GitHub Actions** as the build and deployment source.
4. Push to `main` or run the **Deploy to GitHub Pages** workflow manually.

The workflow builds the app with the right subpath for a project Pages site. For a local production build, use `.env` as above and run `npm run build`.

## Supabase notes

- Email/password sign-up is enabled through Supabase Auth. If email confirmation is on, a new reader must confirm their email before signing in.
- Books, reviews, and comments are publicly readable; only authenticated users can create them, and RLS limits edits/deletes to their owners.
- Cover images are stored in the public `book-covers` Storage bucket. Only signed-in users can upload or delete files in their own user-ID folder; uploads are limited to JPEG, PNG, and WebP files up to 5 MB.
- Publishing a book and its first review uses a database function so both are written together. Reusing an ISBN adds another review to the existing book record.

## Versioning

The app follows Semantic Versioning (`MAJOR.MINOR.PATCH`). Keep `package.json` and `package-lock.json` on the same version, and create a matching Git tag without a `v` prefix (for example, `1.1.1`). Use patch releases for fixes, minor releases for backward-compatible features, and major releases for breaking changes.
