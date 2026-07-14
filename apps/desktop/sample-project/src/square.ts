import { Shape } from './shape';

export class Square implements Shape {
  constructor(private side: number) {}

  computeArea(): number {
    return this.side * this.side;
  }

  area(): number {
    return this.computeArea();
  }
}
