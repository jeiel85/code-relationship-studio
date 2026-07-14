import { Circle as CircleShape } from './circle';
import { describe } from './format';
import { totallyUnresolvablePackageFn } from 'totally-unresolvable-package-xyz';

export namespace App {
  export const version = '1.0.0';
}

export function run(): string {
  const circle = new CircleShape(2);
  circle.scale(1.5);
  return describe(circle, true);
}

export function runUnresolved(): void {
  totallyUnresolvablePackageFn();
}
