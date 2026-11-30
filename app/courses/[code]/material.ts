// What a booklet's time shares are shares of, in words. A booklet counted from lectures
// (basis.lectures above 0, every Computer Science one) talks of lectures; one counted from
// tutorial sets, reader chapters or pages (basis.lectures is 0) talks of course material.
export function materialWords(lectures: number) {
  const counted = lectures > 0;
  return {
    // "12% of the lecture time", "Where the lecture time goes", the card's "with the lecture time".
    time: counted ? "lecture time" : "course material",
    // The card's "with the lecture time of each": "lecture time", or "share of the material" where nothing is timed.
    card: counted ? "lecture time" : "share of the material",
    // "its share of the lecture material".
    share: counted ? "lecture material" : "course material",
    // The legend beside the circle.
    legend: counted ? "Lecture time" : "Course material",
    // The label beside a topic's bar.
    label: counted ? "Lectures" : "Material",
    // "the shares say how the taught sessions are divided".
    divided: counted ? "taught sessions are" : "material is",
  };
}
