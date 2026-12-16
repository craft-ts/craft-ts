import publishedConfig from '../../eslint.published.config.mjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default [...publishedConfig, noDomGlobals];
