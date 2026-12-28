# Practice script: Zero-Waste Cold Starts on Kubernetes

Conf42 DevOps 2027. Matches the 26-slide deck in this folder.

**Total: about 19 minutes** at a calm pace of 130 words a minute, without pauses.

Every word to say is below, slide by slide. Only the small lines in *italics* are not spoken.

---

# The problem

## Slide 1: Zero-Waste Cold Starts on Kubernetes

*Starts at about 0:00, takes about 35 seconds*

*Point at: Nothing. Look at the camera and smile.*

Hi, I'm Mohiadeen Ameerkhan, a Principal Software Engineer at Dell Technologies.

This talk is about services that are slow to start on Kubernetes, and a popular way to fix that: give the pod extra CPU while it starts, then take it back without a restart.

I built it, and I measured it on AWS. Some of what I found was not what I expected. That is what I want to share with you.

---

## Slide 2: Most of this Java start was just waiting

*Starts at about 0:33, takes about 40 seconds*

*Point at: The red bar.*

Let me start with one number. 109 seconds. That is how long this Spring Boot service took before it could answer its first request.

It had a CPU limit of half a core, which is a very common setting.

When I let the same service use up to two cores, it started in 40 seconds. So 69 of those seconds were not real work. They were waiting for CPU.

Now think about a rollout, or a crash at three in the morning. Every new pod pays this price.

---

## Slide 3: One busy minute, then a quiet life

*Starts at about 1:14, takes about 30 seconds*

*Point at: The tall orange bars, then the low green ones.*

Why does this happen? Because starting and running are two different jobs.

When Java starts, it loads classes, connects everything together and compiles code. A Python AI service imports its libraries and loads a model. That takes a lot of CPU.

Then it is over. For the rest of the day, the service needs only a little.

The problem is that we normally give Kubernetes one CPU number for both.

---

## Slide 4: Two settings, two very different jobs

*Starts at about 1:46, takes about 50 seconds*

*Point at: The green block, then the dashed line.*

Before we go on, one minute on the two CPU settings, because the whole talk depends on them.

Think of a restaurant. The request is the table you reserve. It is yours, even if you sit there alone, and you pay for it.

The limit is how far you may spread out if the tables next to you are empty. It costs nothing, but it is not guaranteed.

In this picture, one server has four cores. Green is what our pod reserves. The dashed line is how much it may use if the space is free.

Green is money. The dashed line is only permission. Please remember that.

---

## Slide 5: Every fixed setting makes you give something up

*Starts at about 2:36, takes about 40 seconds*

*Point at: The three cards, left to right.*

So what can you choose?

You can reserve for the peak. It is fast, but for a hundred pods that is about five thousand dollars a month at list price, mostly for CPU that sits idle.

You can reserve for normal running. That is a quarter of the price, but you get the 109 second start.

Or you can keep the small reservation and raise only the limit. Cheap, and fast, but only if there happens to be free CPU at that moment.

Three choices, and each one gives something up.

---

# The popular idea

## Slide 6: The popular fix: start big, then shrink

*Starts at about 3:18, takes about 50 seconds*

*Point at: The three pictures, left to right.*

There is a fourth way, and it has become popular. It is called a startup boost.

When the pod is created, a small webhook raises its CPU, so it gets a big reservation. The pod starts fast. When it is ready, a controller shrinks it again.

The important part: the container is not restarted. Kubernetes changes the CPU while the service is running. That feature is called in-place pod resize, and it is stable since version 1.35.

I did not invent this. Google has an open source project for it, and people have shown it at KubeCon. My question was a different one.

---

## Slide 7: How it works: three steps, no restart

*Starts at about 4:06, takes about 55 seconds*

*Point at: Circles 1, 2 and 3.*

Let me show you exactly how this works, step by step.

Step one. You create a pod that asks for half a core. Before Kubernetes places it, the webhook changes the request to two cores, and writes the original numbers on the pod as a note.

Step two. The scheduler now looks for a server with two free cores. The pod starts there with that space reserved.

Step three. The pod reports Ready. The controller reads the note and asks Kubernetes to put the original request back. Kubernetes changes one number inside Linux, while your service keeps running.

That is the whole trick. The process is never stopped, so connections and memory stay as they are.

---

## Slide 8: Many people show how to do it. When is it worth it?

*Starts at about 4:59, takes about 35 seconds*

*Point at: Nothing. Pause for two seconds after the title.*

Many talks and articles show you how to do this. I found very few that tell you when it is worth it.

It adds a webhook and a controller to your cluster. That is one more thing to run, and one more thing that can break.

So I had two questions. When does it really help? And when the pod is ready, what exactly should it give back?

To answer them, I stopped reading and started measuring.

---

## Slide 9: I tested it 320 times on AWS

*Starts at about 5:35, takes about 40 seconds*

*Point at: The number 320, then the three servers.*

Here is the test. Amazon EKS, with three identical servers, four cores each.

Two services: a Spring Boot app that loads two million rows when it starts, and a Python service that loads a spaCy language model.

Each server was either idle, half busy, or completely full, with another pod fighting for every core.

I measured three things: how fast a pod starts, how fast it answers afterwards, and what happens when traffic suddenly jumps.

In total, 320 runs. All the code and all the raw results are public.

---

# What I found

## Slide 10: Finding 1: with free CPU, you don't need the boost

*Starts at about 6:16, takes about 35 seconds*

*Point at: The two lower bars. They are the same length.*

First finding. When the server has free CPU, look at the two lower bars. They are the same.

Just raising the limit makes Java 2.7 times faster. Adding the webhook, the controller and the reservation adds nothing. Zero.

Python gives the same picture: from 62 seconds to 31, with or without the boost.

So if your servers normally have free CPU, change one number in your YAML and go home early. You do not need this tool.

---

## Slide 11: How much CPU can your startup really use?

*Starts at about 6:51, takes about 40 seconds*

*Point at: The orange blocks, then the formula.*

So how high should the limit be? You can measure that.

My Java service used about 1.7 cores while starting, because part of the work runs in parallel. The Python service used one core. Not more, even when I offered two.

So for Python, a limit of one core is enough. Giving it four would change nothing.

You can check your own service in five minutes. Take the CPU seconds it used until it was ready, and divide by the time it took. That is your number.

---

## Slide 12: Finding 2: on a full server, the boost wins

*Starts at about 7:31, takes about 30 seconds*

*Point at: The bar for 82 s, then the bar for 47 s.*

Second finding. Now the server is completely full.

The higher limit alone is suddenly much weaker: 82 seconds. The boosted pod needs only 47. That is 42 percent less.

Python gains less, about 14 percent, because it needs only one core anyway.

This is where the boost earns its place. Large rollouts on packed servers, or many pods starting again after a server has failed.

---

## Slide 13: When it's crowded, only reservations count

*Starts at about 8:01, takes about 35 seconds*

*Point at: 0.8, then 1.4.*

Why? Go back to the restaurant. When the place is full, permission to spread out is worth very little. The table you reserved is what counts.

Linux does the same. When every core is busy, it shares the CPU by reservation.

With the limit only, my pod got 0.8 cores. With the boost, it got almost 1.4. Same server, same neighbors.

One honest note: that extra CPU comes from the neighbors. The boost moves CPU. It does not create it.

---

## Slide 14: The pod is ready. What should it give back?

*Starts at about 8:38, takes about 45 seconds*

*Point at: The dashed line on the left, then on the right.*

So the boost has its place. But now comes the question that most examples skip.

The pod is ready. What do you take back?

The usual answer is: everything. The reservation goes back to 500 millicores, and the limit too. I call that boost and cap.

But you could also take back only the reservation, and leave the limit high.

Remember: the reservation is the part you pay for. The limit is free. So both of these cost the same, and both start equally fast.

So does it matter which one you choose? It does, and more than you might expect.

---

## Slide 15: Finding 3: capped pods failed 41% of requests

*Starts at about 9:25, takes about 55 seconds*

*Point at: The red line, then the green line at the bottom.*

Third finding, and for me the most important one.

I ran two Python pods with a normal autoscaler. Then I made the traffic jump to almost three times the normal level, and kept it there for five minutes.

The red line shows the capped pods. In the first minute, about two out of three requests failed. After five minutes, one in four was still failing.

The green line at the bottom shows the pods that kept their limit. Nothing failed. Not one request out of more than fifty-eight thousand.

Same reservation. Same price. One setting is different.

To be fair: the servers had free CPU in this test. On full servers, the high limit helps less.

---

## Slide 16: A capped pod can't show how busy it is

*Starts at about 10:18, takes about 50 seconds*

*Point at: 140%, then 100%.*

Why did the capped pods do so badly? Two reasons.

First, they had no room. There was free CPU right next to them, and they were not allowed to touch it.

The second reason is less obvious. The autoscaler looks at how much of its reservation a pod is using. My traffic needed about 140 percent. But a capped pod can never use more than 100. So that is all the autoscaler ever sees.

It thinks: a little busy, let me add one pod. Then it waits, looks again, and adds one more.

The cap does not only slow the pod down. It hides the problem from the tool that should fix it.

---

## Slide 17: Finding 4: one Java setting froze the app for 2.7 s

*Starts at about 11:11, takes about 50 seconds*

*Point at: The long red bar, then the tiny green one.*

The fourth finding is for the Java people.

You will often read this advice: when you shrink the CPU, tell Java to use one processor. I had that advice in an early version of this project myself.

Then I measured it. With one processor, Java quietly picks its oldest garbage collector, called Serial. It stops the whole application while it cleans up. In my service, one full cleanup took 2.7 seconds. For 2.7 seconds, nobody got an answer.

With two processors, Java picked G1, and the longest pause during traffic was 17 milliseconds.

If you keep the limit high, Java always sees two processors, and you never have this problem.

---

# What to do

## Slide 18: Only one setup passed all three tests

*Starts at about 12:01, takes about 45 seconds*

*Point at: The last row.*

Here is everything on one slide.

500 millicores only: slow to start, long pauses, and it fails under a jump.

Higher limit only: a very good default. It is weak in one place, starting on a full server.

Boost and cap: starts fast, but falls over when traffic jumps.

And the last row: boost, but keep the limit. It starts fast on a full server, it answers quickly, and nothing failed.

All four reserve the same 500 millicores once they are running. So this is not about paying more. It is about choosing better.

---

## Slide 19: Give back the reservation. Keep the limit.

*Starts at about 12:45, takes about 15 seconds*

*Point at: Nothing. Say it slowly.*

If you remember only one sentence from this talk, please take this one.

Give back the reservation. Keep the limit.

The reservation is what you pay for. The limit is what saves you when something unexpected happens.

---

## Slide 20: Which setup is right for you?

*Starts at about 13:02, takes about 45 seconds*

*Point at: Follow the arrows from top to bottom.*

So what should you do on Monday?

First question: is your startup really slow because of CPU? If it is waiting for a database, more CPU will not help.

If it is CPU, measure your number and raise the limit to match. For many teams, that is the end of the story.

Second question: do your pods start on full servers? If not, stop there. If yes, add the boost, and keep the limit.

You may have a rule that every pod must be capped. That is fine, but then please test your autoscaler with a real traffic jump first.

---

## Slide 21: Before and after: you change two lines

*Starts at about 13:48, takes about 50 seconds*

*Point at: The green line and the orange line on the right.*

This is what changes for you in practice.

On the left is the deployment before. Half a core requested, half a core as the limit. On a full server, this Java service took 110 seconds to start.

On the right is the same deployment after. I added one label, so the boost policy can find it. And I raised the limit to two cores, because my measurement said this startup can use almost two.

The request did not change. That is important. You still reserve, and pay for, half a core.

The code did not change. The image did not change. And it starts in 48 seconds.

---

## Slide 22: The policy, and what it adds to your cluster

*Starts at about 14:37, takes about 55 seconds*

*Point at: The label on the left, then the four boxes.*

The label needs a policy behind it. This is the whole policy. For pods with this label, give the container two cores, until the pod is Ready.

You write it once, and every deployment with that label gets the boost.

On the right is what you add to your cluster. A webhook and a controller, running as two copies, so one can fail.

It does not run as root. It may read pods, change pods, and resize them. It works only in namespaces that you switch on.

And if it is down, your pods are still created. They just start without the boost.

If you use Google Kubernetes Engine, a startup boost is built in, so you may not need your own.

---

## Slide 23: Why not just use Karpenter?

*Starts at about 15:34, takes about 70 seconds*

*Point at: Row two, then row three.*

You may be wondering: why not just use Karpenter? Good question. It solves a different problem.

Karpenter changes your servers. If pods are waiting because there is no space, it adds a server. If servers are half empty, it moves pods together and removes one.

But look at my slow Java service. It already had a server, with free cores. It was slow because its own limit said half a core. A new server does not change that limit. The pod would be just as slow there.

That is the part this setup fixes. It changes the pod, not the server.

And it is true in the other direction. If your cluster has no space at all, my setup cannot help. Then you need Karpenter.

So use both. When pods give back their reservation, Karpenter has less to pay for. I did not test the two together, so please check that in your own cluster.

---

## Slide 24: Where it fits among the other options

*Starts at about 16:45, takes about 50 seconds*

*Point at: The last row.*

Here are the other tools people ask about.

The pod autoscaler adds more pods. It helps with traffic, but every new pod still has the same slow start.

The Vertical Pod Autoscaler learns the right size of a pod over days. That is very useful, but it was not made for one busy minute. A startup boost is being added to it now.

You can also make the startup itself smaller, for example with Quarkus or a native image. If you can do that, it is the best answer. But it means changing the application.

A startup boost is for the services you already have and cannot rewrite.

---

## Slide 25: Know these limits before you try it

*Starts at about 17:35, takes about 60 seconds*

*Point at: Left side, then right side.*

Before you try this, let me be open about what can go wrong, and about what I did not test.

On the left, three traps. If the boost makes request and limit equal for both CPU and memory, the pod changes its quality of service class. Kubernetes then refuses to shrink it, and it stays big. My webhook now refuses that kind of boost.

A bigger request may not fit on a full cluster, so the pod can stay pending.

And if a container crashes later, it starts again without the boost.

On the right, what I did not test. This was one server type in one region, with two demo services. The traffic test used only Python. So take the method, and measure your own service.

---

## Slide 26: Three things to do this week

*Starts at about 18:34, takes about 40 seconds*

*Point at: The link.*

To finish, three things you can do this week.

One: measure how many cores your startup uses, and set the limit to that number.

Two: if your pods start on full servers, reserve that CPU, but only while they start.

Three: when they are ready, give back the reservation, and keep the limit.

The paper, the code and all 320 test results are in the repository on the screen. Try to prove me wrong. I would love to see your numbers.

Thank you for watching.

---

# Questions people may ask

**Did you invent this?**

> No. Google has an open source tool for it, and people have shown it at KubeCon. I built a small version so I could see every step, and then I measured when it is worth using.

**Should I use your program in production?**

> Look at Google's kube-startup-cpu-boost first, or the feature in Google Kubernetes Engine if you are there. Mine is small and good for learning, but it has not run in production.

**Is this better than Karpenter?**

> They do different jobs. Karpenter changes the number of servers. I change the CPU of one pod while it starts. You can use both. I did not test them together.

**Does Kubernetes do this by itself?**

> Kubernetes gives us the resize without a restart. It does not decide when to do it. The webhook and the controller do that.

**Why not just raise the limit?**

> If your servers have free CPU, do exactly that. The boost helps when the server is full: 47 seconds instead of 82 for Java.

**What happens if your controller is down?**

> New pods still start, just without the boost. A pod that is already boosted keeps the extra CPU until the controller is back.

**Does it change memory?**

> No, only CPU. Lowering memory on a running pod is risky, because the pod can be killed.

**Which Kubernetes version do I need?**

> The resize feature is on by default from 1.33 and stable from 1.35. I tested on 1.36.

**Is a high limit safe for the neighbors?**

> A pod can use free CPU next to it. When the server is full, Linux shares by reservation. If your company needs strict caps, cap the pod, but test a traffic jump first.

**How did you measure cores used?**

> CPU seconds used until the pod was ready, divided by the seconds until ready.

# How to say the difficult words

| Word | Say |
|---|---|
| Kubernetes | koo-ber-NET-eez |
| Karpenter | like the word carpenter |
| spaCy | SPAY-see |
| Quarkus | KWAR-kus |
| webhook | WEB-hook |
| 500m | say: 500 millicores, or half a core |
| YAML | YAM-ul |
| JVM, G1 | say the letters: J V M, G one |
