import { Shape } from './shape';

export const PI = 3.14159;

export class Circle implements Shape {
  static instanceCount = 0;

  radius: number;

  constructor(radius: number) {
    this.radius = radius;
    Circle.instanceCount += 1;
  }

  area(): number {
    return PI * this.radius * this.radius;
  }

  scale(factor: number): void {
    this.radius = this.radius * factor;
  }
}
