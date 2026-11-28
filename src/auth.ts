import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { emailAllowed } from "@/lib/env";

if (!process.env.AUTH_SECRET && process.env.NODE_ENV !== "production") {
  process.env.AUTH_SECRET = "development-only-auth-secret-change-me";
}

const providers = [];
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
    }),
  );
}

export const googleAuthConfigured = providers.length > 0;

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  trustHost: true,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      const email = profile?.email || "";
      if (!emailAllowed(email)) return false;
      if (profile && "email_verified" in profile && profile.email_verified === false) return false;
      return true;
    },
  },
});
