import { api, post } from "./http"

export interface MyDocument {
  id: number
  title: string
  characters: number
  passages: number
  createdAt: string
}

/** The signed-in user's own documents and the state of their searchable index. */
export interface MyCollection {
  collectionId: string
  documents: MyDocument[]
  passages: number
  indexVersion: number
  canRollback: boolean
}

export const searchApi = {
  collection: () => api<MyCollection>("/verifiable-search/my/documents"),
  add: (title: string, content: string) => post<MyCollection>("/verifiable-search/my/documents", { title, content }),
  remove: (id: number) => api<MyCollection>(`/verifiable-search/my/documents/${id}`, { method: "DELETE" }),
}
