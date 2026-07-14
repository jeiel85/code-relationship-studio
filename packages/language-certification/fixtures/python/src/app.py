from circle import Circle as CircleShape
from format import describe
import totally_unresolvable_package_xyz

version = "1.0.0"


def run():
    circle = CircleShape(2)
    circle.scale(1.5)
    return describe(circle, True)


def run_unresolved():
    totally_unresolvable_package_xyz.does_not_exist_externally()
