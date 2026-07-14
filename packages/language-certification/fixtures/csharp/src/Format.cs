namespace Geometry
{
    public static class Format
    {
        public static string Describe(IShape shape)
        {
            return Describe(shape, false);
        }

        public static string Describe(IShape shape, bool verbose)
        {
            return verbose ? "area=" + shape.Area() : shape.Area().ToString();
        }
    }
}
