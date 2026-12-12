import { chapters } from './data';
import { CinematicShell } from './cinematic-shell';
import { Hero } from './hero';
import { Pricing } from './pricing';
import { ProductStory } from './product-chapter';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import { StoryBridge } from './story-bridge';

export function HomePage() {
  return (
    <CinematicShell>
      <SiteHeader />
      <main className="min-h-[100dvh] !overflow-clip !bg-[#090806] text-[#eee5d6] [color-scheme:dark]">
        <Hero />
        <div className="relative isolate">
          <StoryBridge />
          <ProductStory chapters={chapters} />
        </div>
        <Pricing />
        <SiteFooter />
      </main>
    </CinematicShell>
  );
}
