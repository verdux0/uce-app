/**
 * Prepara una imagen para subirla: la reduce (como mucho 1600 px de ancho) y la vuelve a
 * codificar como JPEG. Al redibujarla en un canvas se pierden los metadatos (EXIF), incluida
 * la ubicación GPS que muchos móviles guardan en las fotos: privacidad desde el diseño.
 */
export async function prepareImage(file: File, maxWidth = 1600, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.');
  if (file.size > 25_000_000) throw new Error('La imagen es demasiado grande (máximo 25 MB).');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('No se puede leer esta imagen. Prueba con una foto JPG o PNG.');
  }
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('No se ha podido preparar la imagen.');
  return blob;
}
