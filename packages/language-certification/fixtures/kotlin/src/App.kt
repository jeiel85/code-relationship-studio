package app

import geometry.Circle as CircleShape
import geometry.describe
import totallyunresolvable.doesNotExistExternally

const val version = "1.0.0"

fun run(): String {
    val circle = CircleShape(2.0)
    circle.scale(1.5)
    return describe(circle, true)
}

fun runUnresolved() {
    doesNotExistExternally()
}
