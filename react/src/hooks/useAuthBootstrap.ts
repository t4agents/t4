import { useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase, getUserAvatar } from '../core/supabase';
import { useAuthStore } from '../store/auth-store';
import { useClientStore } from '../store/client-store';
import { useUserProfileStore } from '../store/user-profile-store';

/** Returns a trimmed non-empty string, or null for anything else. */
const readString = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * Mirrors a Supabase user into the app's Zustand stores.
 * Called with `null` on logout, which resets the dependent state.
 *
 * NOTE: `user_metadata` is user-editable. It is fine for display/context
 * (names, active client selection) but must NOT be trusted for authorization.
 * Enforce access server-side (RLS / app_metadata).
 */
function applyUser(user: User | null) {
    const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const clientId = readString(metadata.sbu_client_id);
    const clientName = readString(metadata.sbu_client_name);

    const auth = useAuthStore.getState();
    const profile = useUserProfileStore.getState();

    auth.setUser(user);
    auth.setReady(true);

    profile.setFBAvatar(getUserAvatar(user));
    profile.setFBClientName(clientName ?? '');
    profile.setFBName(readString(metadata.sbu_name) ?? '');

    // Active client (business entity) comes from the user's metadata.
    useClientStore
        .getState()
        .setActiveBE(
            clientId ? { active_zbid: clientId, name: clientName ?? clientId } : null,
        );

    // TODO: hydrate profile from API once the endpoint is ready:
    // if (user) void profile.hydrateFromApi();
}

/**
 * Restores the Supabase session on load and keeps the stores in sync with
 * login / logout / token refresh.
 *
 * `onAuthStateChange` emits an INITIAL_SESSION event right after subscribing,
 * so a separate `getSession()` call is unnecessary. `authReady` flips to true
 * on that first event; route guards should wait for it before redirecting.
 *
 * Keep the callback synchronous: awaiting other Supabase calls inside it can
 * deadlock the client.
 */
export function useAuthBootstrap() {
    useEffect(() => {
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
            applyUser(session?.user ?? null);
        });

        return () => data.subscription.unsubscribe();
    }, []);
}