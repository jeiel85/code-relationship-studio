from shape import Shape, PI


class Circle(Shape):
    instance_count = 0

    def __init__(self, radius):
        self.radius = radius
        Circle.instance_count += 1

    def area(self):
        return PI * self.radius * self.radius

    def scale(self, factor):
        self.radius = self.radius * factor
