import { logoPalette } from "@/domain/colors";

/**
 * Primary and secondary document colours read from a logo (a file being
 * uploaded, or a saved logo's URL), toned down for documents. Null when the
 * logo has no colour (black, white or grey) or can't be read.
 */
export async function logoColours(
  source: Blob | string,
): Promise<{ primary: string; secondary: string } | null> {
  const blob =
    typeof source === "string" ? await (await fetch(source)).blob() : source;
  const bitmap = await createImageBitmap(blob);
  // A small copy is plenty to find the main colours.
  const scale = Math.min(1, 96 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return logoPalette(context.getImageData(0, 0, width, height).data);
}
