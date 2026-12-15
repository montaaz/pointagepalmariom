"use client";

import React from "react";
import { ApolloProvider } from "@apollo/client";
import createApolloClient from "@/lib/apollo-client";

const client = createApolloClient();

import { AuthGuard } from "@/components/auth-guard";
import { ModuleGuard } from "@/components/module-guard";
import { NiceDialogs } from "@/components/nice-dialogs";
import { NiceFile } from "@/components/nice-file";
import { NoTeamNotice } from "@/components/no-team-notice";
import { StaffPushPrompt } from "@/components/push-notifications";
import { ChunkGuard } from "@/components/chunk-guard";

export function Providers({ children }: { children: React.ReactNode }) {
    return (
        <ApolloProvider client={client}>
            <AuthGuard>
                <ModuleGuard>
                    {children}
                </ModuleGuard>
            </AuthGuard>
            <NiceDialogs />
            <NiceFile />
            <NoTeamNotice />
            <StaffPushPrompt />
            <ChunkGuard />
        </ApolloProvider>
    );
}
