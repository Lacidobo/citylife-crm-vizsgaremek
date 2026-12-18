// Profilkép előkészítése feltöltés előtt: négyzetre vágás középről, 256×256 JPEG. Így a feltöltés kicsi
// (a szerver 512 KB-ig fogad), és a telefonos fotók EXIF-adatai (pl. hely) sem kerülnek fel.

export const AVATAR_SIZE = 256;

export async function prepareAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Csak képfájl tölthető fel.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("A kép nem olvasható be. Próbálj JPEG vagy PNG képet.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("A kép feldolgozása nem sikerült.");
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_SIZE,
    AVATAR_SIZE,
  );
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.86),
  );
  if (!blob) throw new Error("A kép feldolgozása nem sikerült.");
  return blob;
}
