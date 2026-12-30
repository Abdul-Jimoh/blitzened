# Blitzened

**A nightly fire drill for the person who runs the home. If you were away for 12 days, could somebody else manage with only the papers you left?**

**Try it now: [blitzened.fly.dev](https://blitzened.fly.dev)**. There is nothing to sign up for.

The agent itself runs on two Fly.io Sprites: one remembers your home, and one is wiped clean before every drill. blitzened.fly.dev is only a small front door that is always awake, so that the page opens at once.

![The first screen: a snowy model house at night with every lamp lit, and the question "Could your home cope if you were away for 12 days?"](art/readme/first-screen.webp)

## Try it in two minutes

1. Open [blitzened.fly.dev](https://blitzened.fly.dev) and press **Start with sound** or **Continue quietly**.
2. Watch the days go by until the house stops on day 4.
3. Answer the one question it asks. **Use the sample answer** fills it in for you.
4. Then open a door: [Run me over](https://blitzened.fly.dev/run-me-over) tries a page of your own, [Take a page out](https://blitzened.fly.dev/take-a-page-out) removes a paper from the sample house, and [Can you trust it?](https://blitzened.fly.dev/can-you-trust-it) shows how often it is wrong.

The sample house and its papers are made up, and the 12 days are simulated. The drills are real runs. "Run me over" starts a real run when there is money left for the day. Otherwise it plays a saved one and says so.

## The problem

In most homes, one person knows where everything is: which bill is paid by phone, who has the spare key, how much medicine the cat gets. In [a study of 3,000 parents in the US](https://bath.ac.uk/announcements/mothers-bear-the-brunt-of-the-mental-load-managing-7-in-10-household-tasks), mothers said they were mostly responsible for 71% of the thinking and planning tasks at home.

Some of what that person knows is on paper. The rest is in their head, and nobody finds out which is which until they are suddenly in hospital.

## What it does

You keep your bills, notes and manuals as plain files in a Box folder. Every night, Blitzened pretends that a reindeer ran you over. You'll be fine, but you won't be home for 12 days.

A stand-in that knows nothing about you gets your papers and tries to run the house. When the papers run out, the house stops. In the sample house that is day 4: the electricity bill has to be paid by phone, and the paper only says "Ines has the account number."

![Day 4: the electricity bill can't be paid, because no paper gives a phone number for Ines](art/readme/stuck.webp)

Then it asks you one question, the one whose answer buys the most days. You type it or say it aloud, the answer is filed beside your papers, and the next drill lasts longer.

![The question: What is Ines's phone number?](art/readme/question.webp)

We ran that whole loop on the Sprites with the sample house. The drill on 28 December lasted 3 of 12 days and asked for Ines's phone number. The answer was said aloud, written down by Deepgram and filed in Box. The drill on 29 December read it there and lasted 7. Both are saved in [proof/loop.json](proof/loop.json), with every reply from the model. The spoken answer was a computer voice, and we started both drills by hand.

It works on a phone, without sound and with motion turned off. Without JavaScript every page can still be read and the saved runs play, but a new "Run me over" needs it.

![Four screens on a phone](art/readme/phone.webp)

## Can you trust it?

Partly, and the site says how far. We hid gaps in ten made-up homes that the drill had never seen. To save the live site's credit, these drills ran on the builder's computer through Claude Code, with the same model, prompts and rules as the Sprites:

| | Result |
|---|---|
| Homes where it stopped on the right day | 9 of 10. We had asked for 9 |
| Hidden gaps it found | 36 of 45 |
| False alarms | 13 |

The one miss stopped too early, not too late. It also walked past 9 gaps without noticing, so a good score is not a promise. These are the results from when the drills ran. On 30 December we made the marking stricter, and by that there are 14 false alarms. We also put a few of the drill's rules right. The page says what both change.

This was the fourth check, and the first to pass. The third, on ten other homes, was meant to be the last: it got 6 of 10. We put right the rules behind its misses, then ran this one on ten new homes, with the answers locked in first. Over all four checks, 25 of 38 drills were right, and every miss was too early. All four are on [the page](https://blitzened.fly.dev/can-you-trust-it).

In the sample house it found 20 of 20 hidden facts over four drills, with no false alarms. That proves less, because the drill was built on that house.

![The page "Can you trust it?", with the results on ten unseen homes at the top](art/readme/can-you-trust-it.webp)

## How it works

```
 your papers ── Box folder
                   │  Box connector
                   ▼
            keeper (Sprite 1)  ── Deepgram connector: writes down a spoken answer
            remembers: the schedule, the history, the money spent
                   │  wipes the stand-in, then hands it tonight's papers
                   ▼
           stand-in (Sprite 2) ── model connector, and nothing else
            forgets: put back to a clean state before every drill
                   │  its plans, each step with a quote
                   ▼
            code checks every quote, counts the days, picks the question
```

- **One Sprite remembers, one forgets.** The keeper lasts. The stand-in is restored to a clean checkpoint before every drill, so it can't remember yesterday's papers.
- **Box refuses the stand-in.** It gets the papers it is handed and can reach only its model. That is what makes the drill honest. [proof/platform.json](proof/platform.json) records the refusal (403) and the wipe.
- **The model tries, code decides.** Every step must quote a paper word for word. Code checks the quote, and catches papers that have run out and codes that would go to your phone. No quote, no credit. The rules are in [src/core/check.ts](src/core/check.ts).
- **The question is found by counting.** Code strikes out the jobs that each answer would settle and sees how many days that adds: [src/story/question.ts](src/story/question.ts).
- **No service's key is on a Sprite.** Box, Deepgram, Anthropic and OpenRouter (the backup) are all reached through Sprites connectors.
- **It can't overspend.** Each run's highest possible cost is set aside before it starts, with 30 cents a day and $2.80 in all, listening included. The backup model has 15 cents of its own: [src/keeper/ledger.ts](src/keeper/ledger.ts). A saved drill of the sample house took about a minute and cost 2 to 3 cents with Claude Haiku 5.5.

**The agent runs on the two Sprites. [blitzened.fly.dev](https://blitzened.fly.dev) is only its front door:** one small Fly.io machine that is always awake, so nobody waits for a Sprite to wake up. It shows the pages and the saved drills, and passes "Run me over" and spoken answers on to the keeper. It has no connectors, and it never runs a drill or touches Box.

## Run it on your computer

You need Node 22.18 or newer. This costs nothing and needs no account or key:

```sh
npm ci
npm run page     # the whole site, with saved runs. It prints its address, http://localhost:4321 if that is free
npm test         # every test, with no network
```

To mark the saved drills again from their raw results:

```sh
npm run score    # the sample house: H1 to H5 found in each of three drills, then PASSED
npm run unseen   # the homes the drill had never seen
```

## Run it for your own home

You need a Fly.io account with Sprites 2, and connectors for Box and Anthropic. Deepgram is needed only for spoken answers.

1. In Fly.io's dashboard, add the connectors. Allow Box and Deepgram for the label `blitzened-keeper`, and the model for `blitzened-model`.
2. Make the two Sprites. The stand-in can reach nothing outside, and the keeper may wipe it and call it:

   ```sh
   O=<your org>
   fly sprites create blitzened-keeper  -o $O --skip-console --label blitzened-keeper  --label blitzened-model
   fly sprites create blitzened-standin -o $O --skip-console --label blitzened-standin --label blitzened-model
   echo '{"rules":[{"domain":"*","action":"deny"}]}' | fly sprites network-policy set blitzened-standin -o $O --file - --yes
   fly sprites grants create blitzened-restore -o $O --service sprite.restore --source-label blitzened-keeper --target-label blitzened-standin
   fly sprites grants create blitzened-drill   -o $O --service drill          --source-label blitzened-keeper --target-label blitzened-standin
   ```
3. Use a Box account made only for this, because the connector reaches everything in the account. In it, make a folder called `Blitzened` with two things inside:
   - `house.json`, which says when you are away: `{ "startDate": "2027-01-04", "days": 12 }`
   - a folder called `house`, with your papers as `.md`, `.txt`, `.csv` or `.eml` files
4. Put both programs on the Sprites. `NIGHTLY=on` starts a drill every night at 02:14 UTC, and `OWNER_HOME` makes your page show the same folder:

   ```sh
   FLY_ORG=$O NIGHTLY=on OWNER_HOME=Blitzened scripts/deploy.sh
   ```
5. Run the first drill now, or wait for the night. Then open your own page, where the question waits for you:

   ```sh
   fly sprites exec -o $O -s blitzened-keeper -- bash -lc 'node ~/blitzened/keeper.mjs night'
   fly sprites services list -o $O -s blitzened-keeper --json                                    # the public_url of "owner"
   fly sprites exec -o $O -s blitzened-keeper -- bash -lc 'node ~/blitzened/keeper.mjs owner-link'  # add this to the end of it
   ```

Keep both addresses of the keeper private, as they are when they are made. The one called `page` shows the drills of the `Blitzened` folder. Ours is public only because our house is made up.

## What it doesn't do

- It never does anything in the real world. Nobody is rung and nothing is paid.
- It takes each day by itself, so it misses a job that has to be started the day before.
- It is built never to ask for a password, a PIN or a bank code, because answers are kept as plain files.
- It is for homes only.

## Licence

[MIT](LICENSE).

## Credits

The model house was built and rendered for this project in Blender, with models and textures from [Poly Haven](https://polyhaven.com) (CC0). The music is our own arrangement of the traditional carol "God Rest You Merry, Gentlemen". The narrator is a computer voice from ElevenLabs. The fonts are Atkinson Hyperlegible Next and Mono, and Besley, under the [SIL Open Font License](site/fonts/OFL.txt).

Built for [Hack-mas 2026](https://fly.io/hackmas) by Fly.io.
