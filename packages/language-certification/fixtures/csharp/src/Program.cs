using Geometry;
using Unresolvable = TotallyUnresolvableNamespaceXyz;

namespace App
{
    public static class Runner
    {
        public const string Version = "1.0.0";

        public static string Run()
        {
            var circle = new Circle(2);
            circle.Scale(1.5);
            return Format.Describe(circle, true);
        }

        public static void RunUnresolved()
        {
            Unresolvable.DoesNotExistExternally();
        }
    }
}
