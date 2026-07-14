package geometry

class Circle(var radius: Double) : Shape {
    companion object {
        const val PI = 3.14159
        var instanceCount: Int = 0
    }

    init {
        instanceCount += 1
    }

    override fun area(): Double {
        return PI * radius * radius
    }

    fun scale(factor: Double) {
        radius = radius * factor
    }
}
