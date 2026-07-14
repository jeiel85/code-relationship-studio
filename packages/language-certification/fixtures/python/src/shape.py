from abc import ABC, abstractmethod

PI = 3.14159


class Shape(ABC):
    @abstractmethod
    def area(self):
        raise NotImplementedError
