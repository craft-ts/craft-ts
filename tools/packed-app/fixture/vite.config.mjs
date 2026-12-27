import { writeFileSync } from 'node:fs';
import { craftStyle } from '@craft-ts/style/vite';

/** What the bundle was made of, so the check can tell where it came from. */
const recordModules = () => ({
  name: 'record-modules',
  generateBundle() {
    writeFileSync('modules.json', JSON.stringify([...this.getModuleIds()]));
  },
});

export default { plugins: [craftStyle(), recordModules()] };
