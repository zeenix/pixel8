# A tour of the examples

The repository ships example carts under
[`examples/`](https://github.com/zeenix/pixel8/tree/main/examples) — each a
standalone project you can open, run and take apart. They are all playable
right here (and on the [cart shelf](play/index.html)), and most are the
worked answer to one of this book's chapters.

The example carts and the code samples in this book are under the
[MIT license](https://github.com/zeenix/pixel8/blob/main/examples/LICENSE).
You can copy from them into your own cart, whatever its license, if you pass
on the license text.

From a source checkout, any of them opens in the console:

```sh
cargo console -- examples/platformer     # then type `run`
```

Or crack open the published cartridges: save a `.png` from the
[shelf](play/index.html) and `load` it — the examples embed their source, so
`import` turns any of them back into an editable project.

## sprite_move

Sprites, flipping, and a two-frame walk cycle driven by a frame counter —
the [Drawing](drawing.md) chapter, in 60 lines.
[Source](https://github.com/zeenix/pixel8/blob/main/examples/sprite_move/src/lib.rs).

<div class="cart-embed">
<iframe src="play/sprite_move.html" title="sprite_move — playable cart" loading="lazy"></iframe>
</div>

## platformer

The capstone: run, jump, collect coins, stomp (or dodge) the badie, grab the
trophy before the clock runs out. Almost every chapter of this book is in
here, in a few hundred lines split into small modules:

- **map + sprite flags** as the collision system (solid tiles carry flag 0, the
  badie's sprites flag 1);
- a **camera** that follows the hero, with the HUD drawn in screen space;
- the falling, the walls *and* the edge of the level from the `physics` feature:
  the scene is one **[`World`]** of two seats, which owns where the hero and the
  badie are, how fast, and what they last ran into. The walls are declared on it
  once (the same flag the map marks its solid tiles with), it owns the level's
  **[`Gravity`]**, and each actor is described by a **[`MemberBuilder`]** — the
  **[`Bounds`]** it covers, the rectangle the hero may never leave
  (**[`confined_to`]**), the **[`wearing`]** cell that says the badie is a badie
  — and **[enlisted][`enlist`]** in it, keeping the **[`MemberId`]** handle that
  comes back beside its own game data. A single **[`step`]** an update pulls the
  hero down, stops it at the solid tiles, holds it inside the level, patrols the
  badie and tells each of them what it met; one **[`draw`]** a frame puts both
  on screen where the step moved them (so running jumps climb clean staircases),
  each in the look its update gave it — the cell it wears, which way it faces;
- nothing walks a pair of casts: the badie's sprites are flagged, so the hero's
  **[`contacts`]** report having met one in **[`touches`]** and the cart only
  decides whether that was a ram or a stomp — same frame, so a stomped badie is
  **[retired][`retire`]** on the spot;
- coins collected by **rewriting the map** in RAM and put back on restart;
- the best score kept in **[storage](storage.md)** across runs;
- win/lose **music held inside the game-state enum** — leaving the state
  drops the [`PlayingMusic`](audio.md#playing-music) handle, stopping the song;
- `heapless::Vec` and the SDK's `printf!` in a `#![no_std]` cart.

[Source](https://github.com/zeenix/pixel8/tree/main/examples/platformer/src).

<div class="cart-embed">
<iframe src="play/platformer.html" title="platformer — playable cart" loading="lazy"></iframe>
</div>

## sfx_demo

A four-pad soundboard: each arrow key fires a slot via `ctx.sfx`, with the
pads lighting up on the screen — the sound half of
[Sound and music](audio.md).
[Source](https://github.com/zeenix/pixel8/blob/main/examples/sfx_demo/src/lib.rs).

<div class="cart-embed">
<iframe src="play/sfx_demo.html" title="sfx_demo — playable cart" loading="lazy"></iframe>
</div>

## music_demo

Starting and stopping a song with fades, the `PlayingMusic` handle held in
an `Option`, and dancing bars while it plays — the music half of the same
chapter.
[Source](https://github.com/zeenix/pixel8/blob/main/examples/music_demo/src/lib.rs).

<div class="cart-embed">
<iframe src="play/music_demo.html" title="music_demo — playable cart" loading="lazy"></iframe>
</div>

## campfire

Not a game: a scene that plays itself. Nothing reads the buttons and there
is nothing to win — it is an animation that happens to be a cartridge. A
fire burns under a moon and a scatter of stars, one figure sat beside it
rocking in and back, another stood off to the side working through a
cigarette, and an owl blinking on a branch of the old tree; the fire, the
crickets and an occasional hoot loop underneath it all.

The flames are a [`SmokingFire`], one of the SDK's [`plume`] effects, which
sit behind the off-by-default `plume-effects` feature: turn it on and a fire
is three lines of code. Its spent flames carry on as smoke instead of
vanishing, so the column reads as one effect rather than two — and the
cigarette is the same [`Smoke`], turned right down and pointed up-left.
One gusty [`Wind`] from the `physics` feature stands in for the sway both of
them do on their own, so the column wanders on the night air with a lean
towards the tree and never quite repeats itself.
Everything else is the cheapest animation there is: compare `ctx.time()`
against a constant, pick one of two sprites. Scale the fire down for a
candle, point it another way for an exhaust trail.
[Source](https://github.com/zeenix/pixel8/tree/main/examples/campfire/src).

<div class="cart-embed">
<iframe src="play/campfire.html" title="campfire — playable cart" loading="lazy"></iframe>
</div>

[`SmokingFire`]: https://docs.rs/pixel8/latest/pixel8/plume/type.SmokingFire.html
[`Smoke`]: https://docs.rs/pixel8/latest/pixel8/plume/struct.Smoke.html
[`plume`]: https://docs.rs/pixel8/latest/pixel8/plume/index.html
[`Wind`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.Wind.html
[`Gravity`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.Gravity.html
[`Bounds`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.Bounds.html
[`step`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.World.html#method.step
[`World`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.World.html
[`MemberBuilder`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberBuilder.html
[`MemberId`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberId.html
[`enlist`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberBuilder.html#method.enlist
[`retire`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberMut.html#method.retire
[`draw`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.World.html#method.draw
[`confined_to`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberBuilder.html#method.confined_to
[`wearing`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.MemberBuilder.html#method.wearing
[`contacts`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.Member.html#method.contacts
[`touches`]: https://docs.rs/pixel8/latest/pixel8/physics/struct.Contacts.html#method.touches

## stress

Not on the shelf, and not a game: a cart that deliberately allocates and
burns CPU to probe the [limits](limits.md). It's the one example that opts
into `std`, and the fastest way to see the "ran out of memory" and "ran too
long" error screens on purpose.
[Source](https://github.com/zeenix/pixel8/blob/main/examples/stress/src/lib.rs).
