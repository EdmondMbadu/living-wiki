/** Report access tokens must not enter analytics, assistant context or external referrers. */
export function isAnalyticsReportPath(path: string): boolean {
  return /^(?:\/(?:fr|ja|pt|es|de|zh|it|ko|ar|hi|ru))?\/reports\/boards(?:\/|$)/.test(path);
}

export function isPrivateLinkPath(path: string): boolean {
  return isAnalyticsReportPath(path)
    || /^(?:\/(?:fr|ja|pt|es|de|zh|it|ko|ar|hi|ru))?\/(?:mastermind-review|my-reviews|event-itinerary|alter-ego|alter-ego-remove|interview-recap)(?:[/?#]|$)/.test(path);
}
