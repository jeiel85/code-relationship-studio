namespace Geometry
{
    public class Circle : IShape
    {
        public const double Pi = 3.14159;
        public static int InstanceCount = 0;

        public double Radius;

        public Circle(double radius)
        {
            Radius = radius;
            InstanceCount += 1;
        }

        public double Area()
        {
            return Pi * Radius * Radius;
        }

        public void Scale(double factor)
        {
            Radius = Radius * factor;
        }
    }
}
