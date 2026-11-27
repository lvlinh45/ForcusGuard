/**
 * Fisher-Yates unbiased in-place array shuffle (returns a new shuffled copy).
 */
function shuffleArray(source) {
    const array = [...source];
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

module.exports = { shuffleArray };
