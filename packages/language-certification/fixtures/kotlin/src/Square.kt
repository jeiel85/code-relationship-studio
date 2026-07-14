package geometry

class Square(private val side: Double) : Shape {
    fun computeArea(): Double {
        return side * side
    }

    override fun area(): Double {
        return computeArea()
    }
}
