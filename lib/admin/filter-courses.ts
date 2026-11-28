// Pure, so the client component can import it without pulling in the server Supabase client.
// Case-insensitive, ignores extra spaces; every word must appear in the code or the name.
// programme "all" (or empty) means no programme filter.
export function filterCourses<T extends { code: string; name: string; programme_id: string }>(
  courses: readonly T[],
  query: string,
  programme: string,
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return courses.filter((course) => {
    if (programme && programme !== "all" && course.programme_id !== programme) return false;
    const haystack = `${course.code} ${course.name}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
