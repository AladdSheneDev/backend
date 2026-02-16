import { createClerkClient } from "@clerk/backend";

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "murtara-backend" }, 200, request, env);
    }

    if (url.pathname === "/api/me" && request.method === "GET") {
      const authResult = await authenticate(request, env);
      if (!authResult.ok) {
        return json({ error: authResult.error }, 401, request, env);
      }

      const { auth, clerkClient } = authResult;
      const user = await clerkClient.users.getUser(auth.userId);
      const primaryEmail = user.emailAddresses.find(
        (email) => email.id === user.primaryEmailAddressId
      );

      return json(
        {
          userId: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: primaryEmail?.emailAddress ?? null
        },
        200,
        request,
        env
      );
    }

    return json({ error: "Not found" }, 404, request, env);
  }
};

async function authenticate(request, env) {
  if (!env.CLERK_SECRET_KEY) {
    return { ok: false, error: "Missing CLERK_SECRET_KEY in worker environment." };
  }

  const clerkClient = createClerkClient({
    secretKey: env.CLERK_SECRET_KEY,
    publishableKey: env.CLERK_PUBLISHABLE_KEY
  });

  const authorizedParties = parseCsv(env.CLERK_AUTHORIZED_PARTIES);
  const requestState = await clerkClient.authenticateRequest(request, {
    authorizedParties: authorizedParties.length > 0 ? authorizedParties : undefined
  });

  if (!requestState.isAuthenticated) {
    return { ok: false, error: "Unauthorized" };
  }

  const auth = requestState.toAuth();
  if (!auth.userId) {
    return { ok: false, error: "No user in session" };
  }

  return { ok: true, auth, clerkClient };
}

function parseCsv(value = "") {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function json(payload, status, request, env) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(request, env)
    }
  });
}

function corsHeaders(request, env) {
  const requestOrigin = request.headers.get("origin");
  const configuredOrigin = env.CORS_ORIGIN || "";
  const allowOrigin =
    configuredOrigin === "" ? requestOrigin || "*" : configuredOrigin;

  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "access-control-allow-credentials": "true",
    vary: "origin"
  };
}
