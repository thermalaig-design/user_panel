import { lazy } from "react";

export function lazyPage(factory) {
  const PageComponent = lazy(factory);
  PageComponent.preload = factory;
  return PageComponent;
}
