import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type PrepMark, type PrepQuestion, type PrepSection } from "./client";

const pk = ["prep"] as const;

export function usePrepBank() {
  return useQuery({
    queryKey: pk,
    staleTime: Infinity,
    queryFn: async () => unwrap(await api.GET("/prep")),
  });
}

function patchQuestion(qid: string, patch: Partial<PrepQuestion>) {
  return (old: PrepSection[] | undefined) =>
    old?.map((s) => ({
      ...s,
      topics: s.topics.map((t) => ({
        ...t,
        questions: t.questions.map((q) => (q.id === qid ? { ...q, ...patch } : q)),
      })),
    }));
}

/** Optimistic: the mark flips instantly, the server catches up. */
export function useMarkQuestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { question_id: string; status: PrepMark | null }) =>
      unwrap(await api.PUT("/prep/progress", { body: v })),
    onMutate: (v) => {
      qc.setQueryData<PrepSection[]>(pk, patchQuestion(v.question_id, { status: v.status }));
    },
    onError: () => qc.invalidateQueries({ queryKey: pk }),
  });
}

/** Your own answer or story for a question. */
export function useSaveNotes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { question_id: string; notes: string }) =>
      unwrap(await api.PUT("/prep/notes", { body: v })),
    onMutate: (v) => {
      qc.setQueryData<PrepSection[]>(
        pk,
        patchQuestion(v.question_id, { notes: v.notes.trim() || null }),
      );
    },
    onError: () => qc.invalidateQueries({ queryKey: pk }),
  });
}
