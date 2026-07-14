from typing import overload


@overload
def describe(shape) -> str: ...
@overload
def describe(shape, verbose: bool) -> str: ...
def describe(shape, verbose=False):
    return f"area={shape.area()}" if verbose else str(shape.area())
