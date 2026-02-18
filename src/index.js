import { createClerkClient } from "@clerk/backend";

const DEFAULT_ADMIN_EMAIL = "aladdinshenewa@outlook.com";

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
      const session = await getSessionContext(request, env);
      if (!session.ok) {
        return json({ error: session.error }, session.status, request, env);
      }

      return json(
        {
          userId: session.user.id,
          firstName: session.user.firstName,
          lastName: session.user.lastName,
          email: session.primaryEmail,
          isAdmin: session.isAdmin,
          disabled: session.isDisabled
        },
        200,
        request,
        env
      );
    }

    if (url.pathname === "/api/admin/users" && request.method === "GET") {
      const session = await getSessionContext(request, env);
      if (!session.ok) {
        return json({ error: session.error }, session.status, request, env);
      }
      if (!session.isAdmin) {
        return json({ error: "Admin access required." }, 403, request, env);
      }

      const limitParam = Number(url.searchParams.get("limit") || "50");
      const limit = Number.isFinite(limitParam)
        ? Math.min(Math.max(Math.trunc(limitParam), 1), 100)
        : 50;

      const result = await session.clerkClient.users.getUserList({ limit });
      const users = normalizeUsers(result).map((user) =>
        mapUserSummary(user, getAdminEmails(env))
      );

      return json({ users }, 200, request, env);
    }

    const adminActionMatch = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/(disable|enable)$/);
    if (adminActionMatch && request.method === "POST") {
      const [, encodedUserId, action] = adminActionMatch;

      const session = await getSessionContext(request, env);
      if (!session.ok) {
        return json({ error: session.error }, session.status, request, env);
      }
      if (!session.isAdmin) {
        return json({ error: "Admin access required." }, 403, request, env);
      }
  
      const userId = decodeURIComponent(encodedUserId);
      const targetUser = await session.clerkClient.users.getUser(userId);
      const targetEmail = getPrimaryEmail(targetUser) || "";
      const adminEmails = getAdminEmails(env);

      if (adminEmails.includes(targetEmail.toLowerCase())) {
        return json(
          { error: "Cannot modify another admin account." },
          400,
          request,
          env
        );
      }

      if (typeof session.clerkClient.users.updateUserMetadata !== "function") {
        return json(
          { error: "User metadata updates are not available in this Clerk SDK version." },
          500,
          request,
          env
        );
      }

      const nextDisabled = action === "disable";
      const currentPrivateMetadata = targetUser.privateMetadata || {};

      await session.clerkClient.users.updateUserMetadata(userId, {
        privateMetadata: {
          ...currentPrivateMetadata,
          disabled: nextDisabled
        }
      });

      return json(
        {
          ok: true,
          user: {
            id: targetUser.id,
            email: targetEmail,
            disabled: nextDisabled
          }
        },
        200,
        request,
        env
      );
    }

    return json({ error: "Not found" }, 404, request, env);
  }
};

async function getSessionContext(request, env) {
  if (!env.CLERK_SECRET_KEY) {
    return {
      ok: false,
      status: 500,
      error: "Missing CLERK_SECRET_KEY in worker environment."
    };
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
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const auth = requestState.toAuth();
  if (!auth.userId) {
    return { ok: false, status: 401, error: "No user in session" };
  }

  const user = await clerkClient.users.getUser(auth.userId);
  const primaryEmail = getPrimaryEmail(user);

  if (!primaryEmail) {
    return { ok: false, status: 401, error: "No primary email on account" };
  }

  const adminEmails = getAdminEmails(env);
  const isAdmin = adminEmails.includes(primaryEmail.toLowerCase());
  const isDisabled = Boolean(user.privateMetadata?.disabled);

  if (isDisabled && !isAdmin) {
    return {
      ok: false,
      status: 403,
      error: "This account has been disabled. Contact an administrator."
    };
  }

  return {
    ok: true,
    status: 200,
    auth,
    user,
    primaryEmail,
    isAdmin,
    isDisabled,
    clerkClient
  };
}

function getPrimaryEmail(user) {
  const primaryEmailAddress = user.emailAddresses.find(
    (email) => email.id === user.primaryEmailAddressId
  );
  return primaryEmailAddress?.emailAddress || null;
}

function mapUserSummary(user, adminEmails) {
  const email = getPrimaryEmail(user) || "";
  return {
    id: user.id,
    email,
    firstName: user.firstName,
    lastName: user.lastName,
    disabled: Boolean(user.privateMetadata?.disabled),
    isAdmin: adminEmails.includes(email.toLowerCase())
  };
}

function normalizeUsers(result) {
  if (Array.isArray(result)) {
    return result;
  }
  if (Array.isArray(result?.data)) {
    return result.data;
  }
  return [];
}

function getAdminEmails(env) {
  const configured = parseCsv(env.ADMIN_EMAILS);
  const fallback = [DEFAULT_ADMIN_EMAIL];
  return (configured.length > 0 ? configured : fallback).map((email) =>
    email.toLowerCase()
  );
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
  const allowOrigin = configuredOrigin === "" ? requestOrigin || "*" : configuredOrigin;

  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "access-control-allow-credentials": "true",
    vary: "origin"
  };
}
