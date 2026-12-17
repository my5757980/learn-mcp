// A call that can't be done as asked: an unknown product, too little stock, an order in the wrong state.
//
// The inventory code throws one inside its transaction, so whatever the call had written so far is rolled back, and
// the tool answers with the message (src/tools/results.ts). So a refusal always means that nothing was changed. The
// message is written for the person and the model: what is wrong, and what to do instead. Stored text in it is
// quoted with asData (src/shared/text.ts).

export class Refusal extends Error {
  override name = "Refusal";
}
