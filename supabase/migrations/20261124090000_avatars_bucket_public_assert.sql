-- Assert the avatars bucket state — the bucket was found flipped to private
-- in the dev project (done via dashboard, outside migrations), which broke
-- the app's public-URL avatar rendering (uploads succeeded, images 404'd).
-- UPDATE (not INSERT) so this also repairs drifted environments.
UPDATE storage.buckets
SET public = true,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'avatars';
