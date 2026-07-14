# 샘플 프로젝트

Code Relationship Studio를 처음 사용하시나요? 이 폴더는 코드 관계 그래프 기능을
바로 체험해 볼 수 있도록 넣어 둔 작은 "도형(shape)" 예제입니다.

`src/` 안에서 다음 관계를 그래프로 확인할 수 있습니다.

- `shape.ts`의 `Shape` 인터페이스를 `circle.ts`의 `Circle`, `square.ts`의 `Square`가 구현
- `app.ts`가 `Circle`을 생성해 호출하고, `format.ts`의 `describe()` 함수를 호출
- `app.test.ts`가 `app.ts`의 `run()`을 테스트

그래프에서 노드를 클릭하면 관계선이 강조되고 해당 코드 위치가 편집기에 미리보기로
열립니다. 왼쪽 파일 탐색기에서는 더블클릭하면 탭이 고정되어 계속 열어 둘 수 있습니다.
