import { ApolloClient, InMemoryCache, ApolloLink } from "@apollo/client";
import { BatchHttpLink } from "@apollo/client/link/batch-http";
import { setContext } from "@apollo/client/link/context";
import { onError } from "@apollo/client/link/error";

const createApolloClient = () => {
    const authLink = setContext((_, { headers }) => {
        // Get user name from local storage
        let userName = "";
        if (typeof window !== "undefined") {
            try {
                const stored = window.localStorage.getItem("palmariom_user");
                if (stored) {
                    const parsedUser = JSON.parse(stored);
                    userName = parsedUser.name || parsedUser.username || parsedUser.displayName || (parsedUser.firstName ? `${parsedUser.firstName} ${parsedUser.lastName || ''}`.trim() : "") || "";
                }
            } catch (e) { }
        }

        return {
            headers: {
                ...headers,
                "x-user-done": userName,
            }
        }
    });

    const getUri = () => {
        if (typeof window !== "undefined") return "/api/graphql";
        // On server, we need absolute URL. Default to localhost for dev.
        return (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000") + "/api/graphql";
    };

    const httpLink = new ApolloLink((operation, forward) => {
        // Fallback to regular Fetch if Batching is not needed or causing issues
        const uri = getUri();
        operation.setContext({ uri });
        return forward(operation);
    }).concat(new BatchHttpLink({
        uri: typeof window !== "undefined" ? "/api/graphql" : "http://localhost:3000/api/graphql",
        batchInterval: 20,
        batchMax: 10,
    }));

    // The server session ended (or never existed): forget the local user and go to the sign-in page.
    const sessionLink = onError(({ graphQLErrors }) => {
        if (typeof window === "undefined") return;
        if (!graphQLErrors?.some((e) => e.extensions?.code === "UNAUTHENTICATED")) return;
        const path = window.location.pathname;
        if (path.startsWith("/login") || path.startsWith("/espace")) return;
        try { window.localStorage.removeItem("palmariom_user"); } catch (e) { }
        window.location.replace("/login");
    });

    return new ApolloClient({
        link: sessionLink.concat(authLink).concat(httpLink),
        cache: new InMemoryCache({
            typePolicies: {
                Query: {
                    fields: {
                        personnelStatus: {
                            keyArgs: ["date"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                        getAdvances: {
                            keyArgs: ["month"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                        getPayroll: {
                            keyArgs: ["month"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                        getRetards: {
                            keyArgs: ["date"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                        getAbsents: {
                            keyArgs: ["date"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                        getExtras: {
                            keyArgs: ["month"],
                            merge(existing, incoming) {
                                return incoming;
                            },
                        },
                    },
                },
            },
        }),
        defaultOptions: {
            watchQuery: {
                fetchPolicy: 'cache-and-network',
                nextFetchPolicy: 'cache-first',
                errorPolicy: 'all',
            },
            query: {
                fetchPolicy: 'cache-first',
                errorPolicy: 'all',
            },
        },
    });
};

export default createApolloClient;
