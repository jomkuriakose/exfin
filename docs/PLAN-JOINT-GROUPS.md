# Joint groups: the plan

A joint group is a group with money of its own, such as a family. It takes part in a transaction like a person, and you see your spending with it or without it. The plan has six steps. Each is useful by itself, and each is started only when it has been asked for.

| Step | What it adds | Status |
|---|---|---|
| 1 | **Joint groups, and the group as a person.** Simple or joint when you add a group; the group under **Paid by** and **For**; settling up with it; its page; the choice between all mine, without the group, and the whole group | Live since 28 December 2026 |
| 2 | **Joint accounts.** What the group pays comes out of its account. Transfers in and out, income, and your part in your net worth | Live since 28 December 2026 |
| 3 | **Joint budgets.** Categories that are the same for everyone, with limits and saving targets for the whole group | Live since 28 December 2026 |
| 4 | **Repeating group payments.** Shared by all, added once whichever phone opens first, with reminders, and part of the forecast | Live since 28 December 2026 |
| 5 | **Joint investments.** What the group holds, its gain, and all that the group owns | Live since 28 December 2026 |
| 6 | **A group inside an activity.** On a trip with another family, each family takes part as one | Live since 30 December 2026 |

## How each payment counts

For a family of two with equal parts. `tests/joint.test.ts` checks these.

| What happens | Paid by | For | All mine | Without group | Whole group | Who owes |
|---|---|---|---|---|---|---|
| Groceries, ₹4,000 | Our family | Our family | ₹2,000 | ₹0 | ₹4,000 | Nobody |
| Family dinner, ₹5,000 | You | Our family | ₹2,500 | ₹0 | ₹5,000 | Our family owes you ₹5,000 |
| Dinner with Meera, ₹3,000 | You | Our family ₹2,000, Meera ₹1,000 | ₹1,000 | ₹0 | ₹2,000 | Our family owes you ₹2,000, Meera ₹1,000 |
| Shoes for you, ₹1,500 | Our family | You | ₹1,500 | ₹1,500 | ₹0 | You owe Our family ₹1,500 |
| Your own lunch, ₹300 | You | You | ₹300 | ₹300 | ₹0 | Nobody. The family never sees it |

With a joint account of the family. `tests/jointaccounts.test.ts` checks these. Net worth is what is in the accounts, without what people owe each other:

| What happens | Joint account | Your net worth | Your spending or income | Who owes |
|---|---|---|---|---|
| Groceries from the joint account, ₹4,000 | −₹4,000 | −₹2,000 | ₹2,000 spent | Nobody |
| Shoes for you from the joint account, ₹1,500 | −₹1,500 | −₹750 | ₹1,500 spent | You owe Our family ₹1,500 |
| You put in ₹5,000 from your bank | +₹5,000 | −₹2,500: half of it is now the other's | None | Nobody |
| You take out ₹1,000 | −₹1,000 | +₹500 | None | Nobody |
| Interest of ₹200 | +₹200 | +₹100 | ₹100 income | Nobody |
| You pay back ₹700 for the shoes | +₹700 | −₹350 | None | You owe ₹700 less |

With an investment account of the family. `tests/jointinvestments.test.ts` checks these. An account with holdings is worth what they are worth, so what was bought or sold shows in it once someone has changed the holding too:

| What happens | Joint accounts | Your net worth | Your spending or income | Counts as invested |
|---|---|---|---|---|
| The group buys a fund for ₹5,000 from its bank | −₹5,000 in the bank | −₹2,500, and +₹2,500 with the holding | None | ₹5,000 for the group, ₹2,500 for you |
| It sells some for ₹3,000 | +₹3,000 in the bank | +₹1,500, and −₹1,500 with the holding | None | ₹3,000 and ₹1,500 less |
| A dividend of ₹200 | +₹200 | +₹100 | ₹100 income | Nothing |
| You move ₹4,000 from your bank to it | +₹4,000 with the holding | −₹4,000, and +₹2,000 with the holding | None | ₹4,000 for the group, ₹2,000 for you |
| Someone enters a price that makes it worth ₹1,000 more | +₹1,000 | +₹500 | None | Nothing |

In an activity where your family and Bob's take part as one, with Meera there by herself. `tests/jointactivities.test.ts` checks these:

| What happens | Between the families | Inside your family | Your spending |
|---|---|---|---|
| You pay a dinner of ₹6,000 for all | Your family gets ₹2,000 from Bob's and ₹2,000 from Meera | It owes you ₹6,000 | ₹1,000 |
| Bob pays a taxi of ₹900 for the two families, ₹300 of it for yours | Your family owes Bob's ₹300 | Nothing | ₹150 |
| Bob's family pays yours ₹1,700, into the joint account | Bob's family is even with yours | Nothing | None |
| Your family pays you ₹6,000 | Nothing | You are even | None |
| Meera pays ₹700 for a kite for you alone | Your family owes her ₹700 | You owe it ₹700 | ₹700 |

## Decisions

- **Simple is the default.** Groups from before stay simple and can become joint. A joint group cannot become simple again: its bills would name a person who does not exist.
- **The group's ID stands in the bill.** `shared.payers` and `shared.shares` hold it like a person's ID. So splitting, rounding, debts and sharing work as before, and the server needed no change.
- **Who sees a bill.** One with only the group and its members belongs to the group. With someone from outside in it, it goes to a space for exactly those people: each member, and each friend.
- **Parts belong to the group, not to each bill,** so that every total fits. A change counts for earlier bills too.
- **A joint account is an account with a `groupId`,** and lives in the group's space. The server needed no change for it either. It can be of any type. A house, a car or a loan of the group is such an account too.
- **What goes out of a joint account, the group paid.** `jointly` in `lib/joint.ts` sees to that for every change, whichever page it comes from. Otherwise one of you would see another balance than the other.
- **An income into a joint account is the group's,** whoever earned it. A salary that is yours goes into an account of yours first.
- **An account of yours is made joint by a new one** that gets all the money. So nobody sees what you did with it before.
- **No transfer straight from one joint group to another:** neither would see where the money came from. The form asks for two transfers.
- **Categories and budgets are part of the group,** in `Group.joint`, not records of their own. So they are shared, merged and backed up with it, and the server needed no change. Two changes are merged budget by budget. A group can have 100 of each.
- **A category in a bill is only an ID** (`shared.categories`). Its name is in the group, so a friend from outside learns nothing from it. When a category is deleted, no bill has to be sent again.
- **One category for each payment and group.** Your own tags can still divide it for yourself.
- **The group is counted by its categories, you by your tags.** For what you did not tag, the category counts as your tag of the same name. So nobody has to say twice what something was for.
- **A budget of the group keeps its currency and the day its month begins.** The members can have other settings, and still see the same numbers.
- **The group saves what its accounts gain.** Most of what it gets is put in by its members, which is no income. So a target needs a joint account.
- **Your own budgets go on counting your part of the group.** The budgets of the group stand beside them, and are not taken off "Left to budget".
- **A repeating payment is the group's when each bill from it would be.** There is no box to tick. `repeatsIn` in `lib/joint.ts` decides. With someone from outside in it, it stays with whoever set it up, and only the bills are shared.
- **It is a shared record of its own**, like a joint account: the bill to copy, how often, and how far it has been added. The server needed no change. Everyone's own account, tags and note for it stay private, and go into each payment, whoever's device adds it.
- **Added once** in two ways. The ID of each payment follows from the repeating payment and the day, so two devices that add the same one end with one. And a device adds what is due only right after it has read what the others did, so it knows a new amount, or that it was stopped. Offline, it waits under **Due now**, and can be added by hand.
- **Stopping counts more than adding, and less than changing.** If one stops it while another's device adds a payment, it stops. If another changes it at the same moment, it stays.
- **What the group holds is a shared record of its own,** like a joint account: name, kind, quantity, price, cost and two dates. The server needed no change. A holding belongs to the group because its account does (`holderOf` in `lib/joint.ts`). Moved to an account of your own, it is yours alone, and the others no longer have it.
- **Quantity and cost belong together,** and so do a price and its day. If two people change the same pair, the one saved first stands, never the quantity of one with the cost of the other. Of two new prices, the later day counts.
- **A new price is no news.** Prices change all the time, so nobody is told, and no phone rings. Buying more, or deleting one, is told.
- **Deleting counts more than a new price, and less than any other change.**
- **What the group buys, it still has.** So buying is no spending of the group, needs no category, and lowers nothing that it saved.
- **An investment account of yours is made joint with what it holds.** What it is worth moves in one transfer. The starting balances of both accounts take up the difference between that and what you once paid in, so that your net worth of earlier months stays as it was.
- **The mix you aim for is yours,** and compares with your part. With **Whole group**, Investments leaves it out.
- **In an activity, people stay members, and count through their group.** `Group.sides` says who is there with which joint group. So everyone sees the bills as before, and the server needed no change.
- **Two sums that never mix.** The families are even or not among themselves, whoever of them paid. What a family owes its own people for it is settled on its own page, and no other family sees it.
- **Each family adds itself.** Only its own ExFin knows who is in it. Another family that is there without ExFin can be a person with that name.
- **One family counts as one share,** as in any bill. The activity can say that its bills are split by the number of people instead. It fills in the form, and can be changed in each bill.
- **You take part with one joint group.** With two, your part would count twice.
- **Earlier bills stay divided as they were** when a family joins later. The debts follow from who is in the family, so they are right at once.
- **A family that is in bills of the activity can't be taken out of it.** The bills would name a group that the others don't know.
- **Nobody drops out of an activity unnoticed.** If a family no longer takes part as one, its people stay by themselves. If someone leaves the family, they stay in the activities that have bills with them, and still count for the family there. Otherwise a trip that was settled long ago would show new debts.
- **A bill for the family alone can be in the activity** if you choose so there. Otherwise it belongs to the family.
- **Two families with the same name** are told apart by whose they are, such as "Our family (Bob's)".
- **Whoever leaves the group** gets no more of these payments. Someone who was taken out keeps a copy, but nothing is added from it without asking.
- **Nobody's phone rings for a payment that ExFin adds by itself.** Everyone has reminders of their own for it. The list under **Notifications** still has it.
- **Older versions of ExFin** know nothing of joint groups. They show the group as a person, and leave its settings out when they change its name. A newer version puts them back. After an update, everything shared is read once more (`READS` in `sync/share.ts`).
