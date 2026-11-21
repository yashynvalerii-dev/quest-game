// Quest Game palette for Node-RED. The blocks only describe a quest: Node-RED is the window for drawing its logic
// (owner 2026-11-21). They do nothing at runtime — the scheme is exported and loaded into Quest Game, which converts
// it to quest format v2 (public/quest/nodered.js) and checks it.
module.exports = function (RED) {
  const types = ['qg-quest', 'qg-task', 'qg-choice', 'qg-parallel', 'qg-message', 'qg-finish'];
  for (const type of types) {
    RED.nodes.registerType(type, function QuestGameBlock(config) {
      RED.nodes.createNode(this, config);
      this.status({});
    });
  }
};
