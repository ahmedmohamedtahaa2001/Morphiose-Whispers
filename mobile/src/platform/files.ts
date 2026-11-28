import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Exports a text file. On Android, `<a download>` is ignored by the WebView, so the
 * file is written to the app cache and handed to the system share sheet, where the
 * user picks Files, Drive, email, Notion, etc.
 */
export async function exportTextFile(filename: string, content: string, mimeType: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (!Capacitor.isNativePlatform()) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([content], { type: mimeType }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return 'downloaded';
  }
  const safeName = filename.replace(/[^\w.-]+/g, '-');
  const written = await Filesystem.writeFile({ path: `exports/${safeName}`, data: content, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
  try {
    await Share.share({ title: safeName, dialogTitle: `Save ${safeName}`, files: [written.uri] });
    return 'shared';
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return 'cancelled';
    throw error;
  }
}

export const today = () => new Date().toISOString().slice(0, 10);
