import { Shape } from './shape';

export function describe(shape: Shape): string;
export function describe(shape: Shape, verbose: boolean): string;
export function describe(shape: Shape, verbose?: boolean): string {
  return verbose ? `area=${shape.area()}` : `${shape.area()}`;
}
