Attribute VB_Name = "Module1"
Option Explicit

Public Const MaxRadius As Double = 1000

Public Sub Main()
    Dim c As New Circle
    c.Radius = 5
    Call ShowArea(c)
End Sub

Private Sub ShowArea(shape As Shape)
    Dim result As Double
    result = shape.Area()
End Sub

Declare Function GetTickCount Lib "kernel32" () As Long
