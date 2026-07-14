package geometry

fun describe(shape: Shape): String {
    return describe(shape, false)
}

fun describe(shape: Shape, verbose: Boolean): String {
    return if (verbose) "area=${shape.area()}" else "${shape.area()}"
}
