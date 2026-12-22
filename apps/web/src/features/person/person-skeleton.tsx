/** The page's frame while the person is on their way; the shell draws the same. */

import { Loading } from "@/components/ui/states.tsx";
import { skeletonVariants } from "@/components/ui/variants.ts";

export function PersonSkeleton() {
  return (
    <div className="person">
      <div className="person-head">
        <span
          className={skeletonVariants({ className: "person-skeleton-face" })}
        />
        <div className="skeleton-lines">
          <span className={skeletonVariants({ shape: "title" })} />
          <span className={skeletonVariants({ shape: "line-80" })} />
        </div>
      </div>
      <div className="person-columns">
        <Loading lines={6} />
        <Loading lines={9} />
      </div>
    </div>
  );
}
