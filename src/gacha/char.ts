export class Character {
    static readonly all: Character[] = [] 

    name: string = "" 
    raryti: 5 | 4 = 5 
    standart: boolean = false 

    constructor(name: string, raryti: 5 | 4, standart: boolean) {
        this.name = name 
        this.raryti = raryti 
        this.standart = standart 
        Character.all.push(this) 
    }

    static findByRarity(rarity: 5 | 4): Character[] {
        return Character.all.filter(character => character.raryti === rarity) 
    }
    static findStandardChar(a: Character[]): Character[]{
        return a.filter(character => character.standart === true) 
    }
    static findNonStandartChar(b: Character[]): Character[]{
        return b.filter(character => character.standart === false) 
    }
}