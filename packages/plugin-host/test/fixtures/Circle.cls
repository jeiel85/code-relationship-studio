VERSION 1.0 CLASS
BEGIN
  MultiUse = -1  'True
END
Attribute VB_Name = "Circle"
Attribute VB_GlobalNameSpace = False
Attribute VB_Creatable = True
Attribute VB_PredeclaredId = False
Attribute VB_Exposed = False
Option Explicit
Implements Shape

Private mRadius As Double

Public Property Get Radius() As Double
    Radius = mRadius
End Property

Public Property Let Radius(ByVal value As Double)
    mRadius = value
End Property

Private Function Shape_Area() As Double
    Shape_Area = 3.14159 * mRadius * mRadius
End Function
