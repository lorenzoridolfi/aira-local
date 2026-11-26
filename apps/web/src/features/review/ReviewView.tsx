// src/features/review/ReviewView.tsx
import { useLocation } from "react-router";
import type { ReviewLocationState } from "./types";
import { ReviewAttributesView } from "./ReviewAttributesView";

export function ReviewView() {
  const location = useLocation();
  const locationState = location.state as ReviewLocationState | null;

  return (
    <ReviewAttributesView
      descricao={locationState?.descricao ?? ""}
      objetivos={locationState?.objetivos ?? ""}
      startAt={locationState?.startAt}
    />
  );
}
