// "Start rating": sends a signed-in student to the course or part they may rate now that has
// the fewest votes (lib/start-rating.ts). The button is a plain link to this address.
import { amsterdamDayOf } from "@/lib/academic-year";
import { getCurrentUser, getProfile } from "@/lib/auth/session";
import { getViewAs } from "@/lib/auth/view-as";
import { withCalendarFrom } from "@/lib/calendar";
import { calendarFrom, parseCalendarFrom } from "@/lib/calendar-return";
import { isRouterRequest } from "@/lib/nudge/handoff";
import { NO_RATER_ID } from "@/lib/rating-states-data";
import { getStartRatingPath } from "@/lib/start-rating-data";

// Locations are paths on this site, not full addresses: behind another host (`next start` on
// the Mac, a proxy) the origin of request.url is the server's own hostname, which the browser
// may not reach. A relative Location is valid for a 303, and the browser resolves it against
// the address it asked for (Next.js's own redirect() in a route handler sends one too).
function redirectTo(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  // The button is a plain link, so the router never fetches this. If it does anyway (a
  // prefetch or client-side navigation), it gets an empty answer that is not RSC data, which
  // makes the browser load the address itself, instead of following the redirect.
  if (isRouterRequest(request.headers)) {
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", Vary: "rsc, next-router-prefetch" },
    });
  }

  // The calendar the button was pressed on, so the course page's "← Calendar" leads back to
  // it. Only a value the calendar's own parser accepts is kept, and calendarFrom writes it out
  // again, so nothing from the address is followed or passed on as it came.
  const place = parseCalendarFrom(new URL(request.url).searchParams.get("from"));
  const from = place ? calendarFrom(place.year, place.curriculum) : null;
  try {
    // Always at request time: the read of request.headers above already ends any prerender
    // (cache components), so the catch below never sees a prerender being given up.
    const user = await getCurrentUser();
    if (!user) return redirectTo(`/login?next=${encodeURIComponent(withCalendarFrom("/start-rating", from))}`);

    const profile = await getProfile();
    // "View as" (the owner only) rates for the chosen programme and year, as on the home page.
    const view = await getViewAs();
    const student = view ?? (profile ? { programme: profile.programme_id, year: profile.year } : null);
    if (!student) return redirectTo("/account");

    // Under "View as" no rating counts as given, as on the home page.
    const path = await getStartRatingPath(view ? NO_RATER_ID : user.id, student, amsterdamDayOf(new Date()));
    return redirectTo(path ? withCalendarFrom(path, from) : "/");
  } catch (error) {
    // Nothing to rate is not an error, but a failed or late read is: the home page is the way out.
    console.error("Start rating: could not work out where to go.", error);
    return redirectTo("/");
  }
}
