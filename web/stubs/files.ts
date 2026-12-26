/** Files kept in memory. A test reads or sets `window.preview` in place of a file dialog. */
export const preview = { saved: null as string | null, pick: null as string | null };
let safety: string | null = null;

export async function saveTextFile(_name: string, content: string): Promise<boolean> {
  preview.saved = content;
  return true;
}
export const pickTextFile = async (): Promise<string | null> => preview.pick;
export const writeSafetyCopy = async (content: string): Promise<void> => {
  safety = content;
};
export const readSafetyCopy = async (): Promise<string | null> => safety;
