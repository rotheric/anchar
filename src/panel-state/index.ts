import type { SelectionItem } from "../shared/types.js";

/** Pure state container for the capture list. No DOM, no browser APIs. */
export interface PanelState {
  readonly items: readonly SelectionItem[];
  readonly statusMessage: string;
}

export type PanelAction =
  | { type: "ADD"; item: SelectionItem }
  | { type: "REPLACE_ALL"; items: readonly SelectionItem[] }
  | { type: "REMOVE"; id: string }
  | { type: "MOVE_UP"; id: string }
  | { type: "MOVE_DOWN"; id: string }
  | { type: "SET_STATUS"; message: string };

export function initialState(): PanelState {
  return { items: [], statusMessage: "" };
}

/** Pure reducer — returns a new state without mutating the input. */
export function reduce(state: PanelState, action: PanelAction): PanelState {
  switch (action.type) {
    case "ADD": {
      const newItem = { ...action.item, userOrder: state.items.length };
      return { ...state, items: [...state.items, newItem] };
    }
    case "REPLACE_ALL": {
      // Rehydration path: background hands us the authoritative list for this
      // tab; renumber userOrder to match incoming order.
      const items = action.items.map((i, idx) => ({ ...i, userOrder: idx }));
      return { ...state, items };
    }
    case "REMOVE": {
      const items = state.items
        .filter((i) => i.id !== action.id)
        .map((i, idx) => ({ ...i, userOrder: idx }));
      return { ...state, items };
    }
    case "MOVE_UP": {
      const idx = state.items.findIndex((i) => i.id === action.id);
      if (idx <= 0) return state;
      const items = [...state.items];
      const tmp = items[idx - 1];
      items[idx - 1] = { ...items[idx], userOrder: idx - 1 };
      items[idx] = { ...tmp, userOrder: idx };
      return { ...state, items };
    }
    case "MOVE_DOWN": {
      const idx = state.items.findIndex((i) => i.id === action.id);
      if (idx < 0 || idx >= state.items.length - 1) return state;
      const items = [...state.items];
      const tmp = items[idx + 1];
      items[idx + 1] = { ...items[idx], userOrder: idx + 1 };
      items[idx] = { ...tmp, userOrder: idx };
      return { ...state, items };
    }
    case "SET_STATUS":
      return { ...state, statusMessage: action.message };
  }
}
