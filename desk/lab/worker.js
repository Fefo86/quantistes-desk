self.onmessage = ({data}) => {
  try {
    self.postMessage({result: self.QLAnalysis.execute(data)});
  } catch (error) {
    self.postMessage({error: error.message || 'Calcolo interrotto per un errore numerico.'});
  }
};
