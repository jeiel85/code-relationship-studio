namespace Geometry
{
    public class Square : IShape
    {
        private readonly double side;

        public Square(double side)
        {
            this.side = side;
        }

        public double ComputeArea()
        {
            return side * side;
        }

        public double Area()
        {
            return ComputeArea();
        }
    }
}
