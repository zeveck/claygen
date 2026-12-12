# Concept pictures to sculpt from

A picture gives a sculpt its design, proportions, colours and expression, and gives you something
to compare every preview sheet against. It's optional: claygen works from a description alone.

## Making one with imagegen2

If the imagegen2 skill is installed (it needs an OpenAI key, and costs a few cents a picture), ask
for one subject as a clay figure, so the picture already has clay's chunky shapes and few colours:

> Stop-motion claymation character figure, handmade from plasticine: *<the subject: shape, colours,
> clothes or none, eyes, expression>*. Chunky simple shapes, soft rounded joins, visible thumbprints
> and small tool marks, matte waxy clay, soft muted colours. Full body, three-quarter view,
> centered, on a plain warm cream paper backdrop, soft warm studio light, soft contact shadow.
> Original design. No text.

```bash
node <imagegen2 skill folder>/generate.cjs --prompt "..." --output concepts/bear.png --quality medium --size 1024x1024
```

- Describe the subject; don't name a franchise or a studio. Image services refuse famous names, and
  the design should be your own anyway.
- For a character from an old public-domain book, describe it as the book does, not as later films
  or toys show it.
- One picture per character is usually enough. For the main character of a game, it's also the
  style anchor: give it as `--image` when making the others, so they match.
- Look at the picture before sculpting, and remake it if it's off: a picture costs cents, a round
  of sculpting costs minutes.

## Using it

Put it in `meta.reference` (a path relative to the model file) or pass `--reference`. The preview
sheet shows it beside the four views. Compare the three-quarter view with it each round:
proportions first, then the silhouette, the face, and the colours (see lesson 6 in modelling.md).
