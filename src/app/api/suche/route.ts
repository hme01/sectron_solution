import { NextResponse } from "next/server";
import { handleApi } from "@/server/http";
import { search } from "@/server/services/overview";

export const dynamic = "force-dynamic";

/** Zentrale Suche; liefert nur, was der Benutzer sehen darf */
export const GET = (req: Request) => handleApi(req, async (user) => NextResponse.json(await search(user, new URL(req.url).searchParams.get("q") ?? "")));
