# AI-assisted journey selection

After a search on **Plan**, use **Recommend a journey**. The selector ranks only
the routes TravelOne already returned. Lowest listed fare, shortest listed time,
fewest transfers and least walking are exact comparisons. **Best balance** can
use the configured language model to choose among routes that aren't worse on
every comparison metric.

The model sees an anonymous list of numbered options, total fare, travel time,
transfer count, walking distance and whether the fare includes estimates. It
does not receive addresses, map coordinates, names, routes, passenger details
or free-form prompts. It can return only a valid option number. All displayed
numbers come from the original search results, not generated text.

**Check this journey’s availability** runs the same read-only check as before.
The model cannot reserve a leg, establish a fare, confirm availability or take
payment. Where a provider is not connected, follow the operator’s handoff.

## Server settings and limits

The planner works with local comparison rules by default, for guests, or when
the configured model is unavailable, or for lists longer than 16 routes. To switch on model assistance, set
`PLANNER_MODEL_ENABLED=true` in the existing Render service after confirming
the provider quota and billing are acceptable. No separate service or database
migration is needed. The integration uses TravelOne's existing AI module
setting, admin-selected Gemini/OpenAI model, server-side key and per-user
monthly token quota. It limits calls to 4 per user and 12 overall per hour per
running instance, with a short request timeout and no automatic retry. Configure
provider-side rate and billing controls for an account-wide hard cap. Add API
keys as private Render environment variables, never in GitHub or chat.

- When no key is set, sign-in or AI access is missing, a limit is hit, or the
  provider returns an unusable response, the planner labels the result
  **Rules-based pick**. When a valid model result is used, it labels it
  **AI-assisted pick**.
- Usage logs store only the account identifier, model, token counts and the
  existing approximate cost estimate, not the prompt or the trip details.
