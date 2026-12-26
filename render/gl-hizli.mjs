// Başsız Chrome'un 3D çizicisi: Mesa llvmpipe kuruluysa onu kullan (GitHub makinesinde yedek çizici SwiftShader'dan yaklaşık 4 kat hızlı); yoksa eski yol.
import fs from 'node:fs';
export function glOrtam(log = console.log) {
  if (process.env.VK_DRIVER_FILES || process.env.VK_ICD_FILENAMES) return process.env; const d = '/usr/share/vulkan/icd.d'; let f = null; try { f = fs.readdirSync(d).find(x => /^lvp_icd/.test(x)); } catch { }
  if (!f) { log('3D çizici: SwiftShader (yavaş)'); return process.env; } log('3D çizici: Mesa llvmpipe'); return { ...process.env, VK_DRIVER_FILES: `${d}/${f}`, VK_ICD_FILENAMES: `${d}/${f}` };
}
