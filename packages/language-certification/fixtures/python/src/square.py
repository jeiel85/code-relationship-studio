from shape import Shape


class Square(Shape):
    def __init__(self, side):
        self.side = side

    def compute_area(self):
        return self.side * self.side

    def area(self):
        return self.compute_area()
