/**
 * The switch to the second engine. Installing is an explicit call: the package
 * declares `sideEffects: false`, so evaluating this module changes nothing by
 * itself.
 */

// Evaluated first: its evaluation installs the current engine.
import '../interpreter';
import { installMountNode } from '../interpreter/rendered-children';
import { directMountNode } from './direct-mount-node';

export function installDirectEngine(): void {
  installMountNode(directMountNode);
}
