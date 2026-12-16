import baseConfig from '../../eslint.config.mjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default [...baseConfig, noDomGlobals];
